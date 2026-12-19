// Interpretation of the Codex rollouts (<CODEX_HOME>/sessions/YYYY/MM/DD/rollout-<time>-<thread>.jsonl): each line
// updates a CodexState (model, title, numbers, open turn...) and can generate activities (what the character is
// doing) and signals (turn started/finished, plan usage, GitHub event).
//
// Formats (the `history_mode` of session_meta; absent = legacy):
// - paginated (default since 0.158): the conversation comes from `event_msg` `item_completed` (UserMessage, AgentMessage,
//   Reasoning, CommandExecution, FileChange, McpToolCall...). The `response_item`s are the context sent to the model
//   (there are injected messages): only tool calls still without a result count, as an activity in progress;
// - legacy (old threads): `event_msg` user_message/agent_message/agent_reasoning and the `response_item`
//   function_call/function_call_output pairs (exec_command_end only existed in old versions). Basics only.
// Activity ids use the call_id (= id of the completed item = tool_use_id of the hooks): the call seen in progress,
// the PreToolUse hook and the completed item all fall into the same activity.
// Tokens: the `total_token_usage` of token_count is cumulative and the cache is ALREADY included in input (do not add it again).
// Inheritance: only the first session_meta counts; in a forked subagent, the lines with ordinal < subagent_history_start_ordinal
// (and the parent's session_meta, copied right after the header) belong to the parent and are left out.
// Special handling: request_user_input without output (signal 'asking'; the output or the end of the turn give 'answered'),
// tools.update_plan in the code mode JS, children of multiagent v2 (SubAgentActivity started counts and gives the 'spawn'
// signal; the task that arrives via agent_message is the child's title) and extensions (web.search, clock.sleep, image_gen, web::run).
// Unknown line types are ignored; an invalid line never breaks the reading.
export { isEncryptedText, maskedCut } from './mask.module';
export { codexAgentPath, isThreadId, parseSessionMeta, usageFromRateLimits } from './meta.util';
export type { HistoryMode, RolloutMeta } from './meta.util';
export { metaFromLine, parseRolloutLine } from './parse/line.module';
export { applyMeta, contentText, createCodexState, promptText } from './state.module';
export type { CodexLineResult, CodexParseContext, CodexSignal, CodexState } from './state.module';
export {
  commandText,
  deliveredMessage,
  describeCodexPrompt,
  describeCodexTool,
  fileChanges,
  mcpName,
  parseArguments,
  patchFiles,
  pathFromUri,
  planTasks,
  userMessagingText,
} from './tools.util';
export type { FileChangeEntry } from './tools.util';
