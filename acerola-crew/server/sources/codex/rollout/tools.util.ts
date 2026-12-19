// Descriptions of the Codex tools: what the character is doing in each call (command, patch, MCP, web search,
// plan, multi-agent...), by the name it has in the rollout, hook or app. Free text from the model goes through the
// mask (rollout-mask.ts) before any cut. The commands, file changes, plan script and tool descriptions live in tools/;
// this file keeps the small readers of the rollout payloads and the path the rest of the server imports.
import { fileURLToPath } from 'node:url';
import { describePrompt, truncate, type ActivityDescription } from '../../../../shared/activity/activity.module';
import { tr } from '../../../../shared/i18n.module';
import type { TaskItem, TaskStatus } from '../../../../shared/types.type';
import { maskedCut } from './mask.module';
import { contentText } from './state.module';
import { rec, str, type Rec } from './util.util';

export { fileChanges, patchFiles, type FileChangeEntry } from './tools/changes.util';
export { commandText, parsedCmdActivity } from './tools/command.util';
export { describeCodexTool, sleepDesc, webDesc } from './tools/describe.util';
export { planFromScript } from './tools/script-plan.util';

/**
 * Path of a `file://` (cwd and Codex paths come as URLs). Drive (`file:///C:/x/y` → `C:\x\y`) or UNC host become a
 * Windows path on any platform: Docker also reads rollouts written on Windows.
 */
export function pathFromUri(value: unknown): string | undefined {
  const uri = str(value);
  if (!uri) return undefined;
  if (!uri.startsWith('file://')) return uri;
  try {
    const url = new URL(uri);
    const path = decodeURIComponent(url.pathname);
    // localhost: the file:// parser already empties it; a host left over is UNC. A drive letter is also Windows.
    const windows = (url.hostname !== '' && url.hostname !== 'localhost') || /^\/[A-Za-z]:/.test(path);
    return fileURLToPath(url, { windows });
  } catch {
    try {
      return decodeURIComponent(new URL(uri).pathname);
    } catch {
      return uri.slice('file://'.length);
    }
  }
}

/** Function call arguments: JSON string (the usual) or object. */
export function parseArguments(raw: unknown): Rec {
  if (rec(raw)) return rec(raw)!;
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    return rec(JSON.parse(raw)) ?? {};
  } catch {
    return {};
  }
}

/** Tool name in the Claude Code MCP format: `mcp__<server>__<tool>`. */
export function mcpName(server: unknown, tool: unknown): string {
  return `mcp__${String(server ?? '?')}__${String(tool ?? '?')}`;
}

/**
 * Agent message for you in the app's code mode: the `user_messaging.send_message` tool (the app's own MCP, `{text}`)
 * plays the role of the reply. Returns the text, or undefined if it is not that tool.
 */
export function userMessagingText(server: unknown, tool: unknown, args: unknown): string | undefined {
  if (!/user_messag(?:e|ing)[_.]*send_message$/i.test(`${String(server ?? '')}__${String(tool ?? '')}`)) return undefined;
  const text = rec(args)?.text ?? parseArguments(args).text;
  return typeof text === 'string' && text.trim() ? text : undefined;
}

const DELIVERY_COMPLETE = 'codex:code-mode-delivery:v1:complete';
const DELIVERY_INCOMPLETE = 'codex:code-mode-delivery:v1:incomplete:';

/**
 * Reply delivered in code mode, recorded as `response_item` message/assistant with
 * `metadata.delivered_assistant_message` (the marker; in the "incomplete" case the cut text comes in it). Undefined = it is not one.
 */
export function deliveredMessage(line: Rec): { id?: string; text: string } | undefined {
  const marker = str(rec(line.metadata)?.delivered_assistant_message);
  const payload = rec(line.payload);
  if (!marker || !payload || payload.type !== 'message' || payload.role !== 'assistant') return undefined;
  let text = '';
  if (marker === DELIVERY_COMPLETE) text = contentText(payload.content).text;
  else if (marker.startsWith(DELIVERY_INCOMPLETE)) text = marker.slice(DELIVERY_INCOMPLETE.length);
  if (!text.trim()) return undefined;
  const id = str(payload.id);
  return id ? { id, text } : { text };
}

/** Activity of an instruction received by Codex: "Received “…”" (kind 'prompt', the basis of "Finished in X"). */
export function describeCodexPrompt(text: string): ActivityDescription {
  // The detail comes from describePrompt, which cuts before masking: it receives the already masked text.
  const masked = maskedCut(text);
  return { ...describePrompt(masked), text: truncate(tr('Recebeu “{0}”', [truncate(masked, 34)]), 46) };
}

const PLAN_STATUS = new Set<string>(['pending', 'in_progress', 'completed']);

/** `update_plan` steps ({plan: [{step, status}]}) as tasks. */
export function planTasks(args: Rec): TaskItem[] | undefined {
  if (!Array.isArray(args.plan)) return undefined;
  const out: TaskItem[] = [];
  args.plan.forEach((raw, i) => {
    const entry = rec(raw);
    const title = str(entry?.step);
    if (!entry || !title) return;
    const status = typeof entry.status === 'string' && PLAN_STATUS.has(entry.status) ? (entry.status as TaskStatus) : 'pending';
    out.push({ id: String(i + 1), title: maskedCut(title, 120), status });
  });
  return out;
}
