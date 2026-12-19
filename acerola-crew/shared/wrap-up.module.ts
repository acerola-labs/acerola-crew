// The end-of-turn question of the Claude Code app (APP_WRAP_UP_TOOL), turned into a reply the office can answer.
import { cleanText, recordOf } from './text-mask.util';
import type { PendingReply, ReplyOption } from './types.type';

/** Answer buttons the office shows for an end-of-turn question. */
const MAX_REPLIES = 4;
const MAX_ASK_CHARS = 160;
const MAX_RECAP_CHARS = 400;
const MAX_ACTION_CHARS = 40;
const MAX_LABEL_CHARS = 60;
const MAX_MESSAGE_CHARS = 600;

/**
 * The button of one action: the app action (`action`: commit, create_pr...) stays on a button without text, because only
 * Claude Code does it; otherwise the `message` of the action, or its own label (it is what the app sends on click).
 */
function replyOptionOf(item: unknown): ReplyOption | undefined {
  if (!item || typeof item !== 'object') return undefined;
  const action = item as Record<string, unknown>;
  const appAction = cleanText(action.action, MAX_ACTION_CHARS);
  const label = cleanText(action.label, MAX_LABEL_CHARS) || appAction;
  if (!label) return undefined;
  return appAction ? { label, appAction } : { label, message: cleanText(action.message, MAX_MESSAGE_CHARS) || label };
}

/**
 * End-of-turn question of a call to APP_WRAP_UP_TOOL, to answer through the office. `undefined` when the call only
 * summarizes the turn (no `ask`) or when no button is left: then there is nothing to answer here.
 *
 * Each button becomes a text reply: the `message` of the action or, without it, the label itself (it is what the app sends
 * on click). An app action (`action`: commit, create_pr...) stays on the button without text: only Claude Code does it.
 */
export function wrapUpReply(id: string, rawInput: unknown, askedAt: number): PendingReply | undefined {
  const input = recordOf(rawInput);
  const ask = cleanText(input.ask, MAX_ASK_CHARS);
  if (!ask) return undefined;
  const actions = Array.isArray(input.actions) ? input.actions.slice(0, MAX_REPLIES) : [];
  const options = actions.flatMap((item) => replyOptionOf(item) ?? []);
  if (!options.length) return undefined;
  const recap = cleanText(input.recap, MAX_RECAP_CHARS);
  return { id, ask, ...(recap ? { recap } : {}), options, at: askedAt, ...(input.blocked === true ? { blocked: true as const } : {}) };
}
